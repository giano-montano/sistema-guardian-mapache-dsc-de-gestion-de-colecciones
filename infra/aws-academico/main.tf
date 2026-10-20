# AWS académica: el prototipo del curso en AWS Academy Learner Lab (D-18).
#   Lambda con Function URL (A-01) · RDS for PostgreSQL pública con TLS (A-02) · S3 privado (A-03) ·
#   backups de RDS y versionado de S3 (A-04). Todo usa LabRole: el lab no deja crear roles.
# Lo aplica desplegar.sh, desde el CD (A-08) o desde la máquina del arquitecto.
#
# Lo que NO está aquí:
# - los secretos: los crea levantar.sh en SSM. La contraseña de la BD entra como argumento de solo escritura
#   (password_wo) y no queda en el estado;
# - los buckets de medios y de estado: los crea levantar.sh con la CLI, porque una SCP del Learner Lab niega
#   s3:GetBucketObjectLockConfiguration, que el recurso aws_s3_bucket lee siempre (verificado el 2026-10-19).
#   Terraform gestiona toda su configuración, que no necesita ese permiso.

terraform {
  required_version = ">= 1.11"
  required_providers {
    aws     = { source = "hashicorp/aws", version = "~> 6.0" }
    archive = { source = "hashicorp/archive", version = "~> 2.7" }
  }
  # Estado en el bucket matp-tfstate-<cuenta>, con bloqueo nativo de S3. Lo configura comun.sh al hacer init.
  backend "s3" {}
}

provider "aws" {
  region = "us-east-1"
  default_tags {
    tags = { proyecto = "matp", arquitectura = "aws-academico" }
  }
}

variable "prefijo" {
  description = "Prefijo de los recursos del proyecto: la cuenta del lab es compartida con INF384 (D-18)"
  type        = string
  default     = "matp"
}

variable "bucket_medios" {
  description = "Bucket de medios, creado por levantar.sh"
  type        = string
}

variable "db_password" {
  type      = string
  sensitive = true
  ephemeral = true
}

variable "db_password_version" {
  description = "Súbelo para rotar la contraseña (password_wo solo se aplica cuando cambia la versión)"
  type        = number
  default     = 1
}

variable "git_sha" {
  description = "Commit desplegado: lo devuelve /api/salud"
  type        = string
  default     = "local"
}

variable "proteger_bd" {
  description = "Protección contra borrado de la RDS. Solo `levantar.sh bajar` la apaga (A-08)"
  type        = bool
  default     = true
}

data "aws_iam_role" "lab" {
  name = "LabRole"
}

locals {
  funcion    = "${var.prefijo}-api"
  ssm_prefix = "/${var.prefijo}/"
}

# ---------------------------------------------------------------- objetos (A-03, A-04)

resource "aws_s3_bucket_public_access_block" "medios" {
  bucket                  = var.bucket_medios
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_versioning" "medios" {
  bucket = var.bucket_medios
  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_server_side_encryption_configuration" "medios" {
  bucket = var.bucket_medios
  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}

resource "aws_s3_bucket_lifecycle_configuration" "medios" {
  bucket     = var.bucket_medios
  depends_on = [aws_s3_bucket_versioning.medios]
  rule {
    id     = "excel-subidos-7-dias"
    status = "Enabled"
    filter {
      prefix = "imports/"
    }
    expiration {
      days = 7
    }
  }
  rule {
    id     = "versiones-anteriores-90-dias"
    status = "Enabled"
    filter {}
    noncurrent_version_expiration {
      noncurrent_days = 90
    }
  }
}

# El navegador sube y lee directo en el bucket: solo desde el origen de la Function URL.
resource "aws_s3_bucket_cors_configuration" "medios" {
  bucket = var.bucket_medios
  cors_rule {
    allowed_methods = ["GET", "PUT", "HEAD"]
    allowed_origins = [trimsuffix(aws_lambda_function_url.api.function_url, "/")]
    allowed_headers = ["content-type", "content-length", "range", "if-none-match"]
    expose_headers  = ["etag", "content-length", "content-range"]
    max_age_seconds = 3600
  }
}

# ---------------------------------------------------------------- base de datos (A-02, A-04)

data "aws_vpc" "default" {
  default = true
}

# La Lambda va fuera de la VPC y no tiene IP fija: el 5432 queda abierto y la protección es TLS obligatorio,
# verificación del certificado y contraseña fuerte (la misma exposición que Neon en la gratuita).
resource "aws_security_group" "bd" {
  name        = "${var.prefijo}-bd"
  description = "PostgreSQL publico con TLS obligatorio (A-02)"
  vpc_id      = data.aws_vpc.default.id
  ingress {
    from_port   = 5432
    to_port     = 5432
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }
  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }
}

resource "aws_db_parameter_group" "pg18" {
  name   = "${var.prefijo}-pg18"
  family = "postgres18"
  parameter {
    name  = "rds.force_ssl"
    value = "1"
    # Es estático: AWS lo informa así, y con el valor por defecto («immediate») cada plan lo vuelve a cambiar.
    apply_method = "pending-reboot"
  }
}

resource "aws_db_instance" "bd" {
  identifier     = "${var.prefijo}-bd"
  engine         = "postgres"
  engine_version = "18.6"
  # db.t4g.micro (1 GB) se quedó sin memoria durante una importación con 10 usuarios buscando: swap y p95 de ~10 s
  # (RNF-05 no pasa; medido el 2026-10-19). small es la siguiente clase del lab (A-02).
  instance_class               = "db.t4g.small"
  allocated_storage            = 20
  storage_type                 = "gp2"
  db_name                      = "matp"
  username                     = "matp"
  password_wo                  = var.db_password
  password_wo_version          = var.db_password_version
  parameter_group_name         = aws_db_parameter_group.pg18.name
  vpc_security_group_ids       = [aws_security_group.bd.id]
  publicly_accessible          = true
  multi_az                     = false
  backup_retention_period      = 7
  backup_window                = "07:00-07:30" # 02:00 en Lima
  performance_insights_enabled = false
  monitoring_interval          = 0
  auto_minor_version_upgrade   = true
  apply_immediately            = true
  # Un cambio de Terraform que obligue a reemplazar la BD falla aquí en vez de borrar los datos (A-08).
  deletion_protection = var.proteger_bd
  skip_final_snapshot = true # prototipo: el respaldo son los backups automáticos y los snapshots manuales (A-04)
}

# ---------------------------------------------------------------- API y SPA (A-01)

data "archive_file" "lambda" {
  type        = "zip"
  source_dir  = "${path.module}/../../.build/lambda"
  output_path = "${path.module}/../../.build/lambda.zip"
}

resource "aws_cloudwatch_log_group" "api" {
  name              = "/aws/lambda/${local.funcion}"
  retention_in_days = 7
}

resource "aws_lambda_function" "api" {
  function_name    = local.funcion
  role             = data.aws_iam_role.lab.arn
  runtime          = "nodejs22.x"
  architectures    = ["arm64"]
  handler          = "index.handler"
  filename         = data.archive_file.lambda.output_path
  source_code_hash = data.archive_file.lambda.output_base64sha256
  memory_size      = 1769 # 1 vCPU
  timeout          = 900
  depends_on       = [aws_cloudwatch_log_group.api]
  environment {
    variables = {
      # Sin secretos: lambda.ts los lee de SSM (SSM_PREFIX) al iniciar la instancia.
      SSM_PREFIX      = local.ssm_prefix
      GIT_SHA         = var.git_sha
      NODE_OPTIONS    = "--enable-source-maps"
      DB_HOST         = aws_db_instance.bd.address
      DB_CA_PATH      = "/var/task/rds-ca.pem"
      DB_POOL_MAX     = "2"
      S3_BUCKET_MEDIA = var.bucket_medios
    }
  }
}

resource "aws_lambda_function_url" "api" {
  function_name      = aws_lambda_function.api.function_name
  authorization_type = "NONE" # la autenticación es de BetterAuth
  invoke_mode        = "RESPONSE_STREAM"
}

# Una Function URL pública necesita los dos permisos (verificado el 2026-10-19: con uno solo, 403).
resource "aws_lambda_permission" "url" {
  statement_id           = "url-publica"
  action                 = "lambda:InvokeFunctionUrl"
  function_name          = aws_lambda_function.api.function_name
  principal              = "*"
  function_url_auth_type = "NONE"
}

resource "aws_lambda_permission" "invocar_por_url" {
  statement_id             = "invocar-solo-por-url"
  action                   = "lambda:InvokeFunction"
  function_name            = aws_lambda_function.api.function_name
  principal                = "*"
  invoked_via_function_url = true
}

# Lo único no secreto que depende de la URL: va a SSM para no crear un ciclo función ↔ URL.
resource "aws_ssm_parameter" "auth_url" {
  name  = "${local.ssm_prefix}BETTER_AUTH_URL"
  type  = "String"
  value = trimsuffix(aws_lambda_function_url.api.function_url, "/")
}

# ---------------------------------------------------------------- salidas

output "function_url" {
  value = trimsuffix(aws_lambda_function_url.api.function_url, "/")
}
output "funcion" {
  value = aws_lambda_function.api.function_name
}
output "db_host" {
  value = aws_db_instance.bd.address
}
