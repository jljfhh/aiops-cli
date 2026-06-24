#!/bin/bash
#1这里可替换为jar包名字
APP_PATH=$(cd `dirname $0`; pwd)
JAR_NAME=$(ls ${APP_PATH}/*.jar | head -1)
APP_BOOTSTRAP_YML=bootstrap.yaml
APP_LOG=nohup.out
#根据实际情况修改参数
# -agentlib:jdwp=transport=dt_socket,server=y,suspend=n,address=*:5005
JVM="-server -Xms512m -Xmx512m -Dfile.encoding=UTF-8"

#JVM="-Xms128m -Xmx256m"
#使用说明,用来提示输入参数

usage() {
    echo "Usage: sh 执行脚本.sh [start_nacos|restart_nacos|start|stop|restart|status|log]"
    exit 1
}

#检查程序是否在运行

is_exist(){
    pid=`ps -ef|grep $JAR_NAME|grep -v grep|awk '{print $2}' `
    #如果不存在返回1,存在返回0
    if [ -z "${pid}" ]; then
        return 1
    else
        return 0
    fi
}

#启动方法
start(){
    is_exist
    if [ $? -eq "0" ]; then
        echo "${JAR_NAME} is already running. pid=${pid} ."
    else
        #nohup java $JVM -jar $APPFILE_PATH $APP_NAME > /dev/null 2>&1
                #后台启动jar包，且控制环境变量，根据实际情况修改吧。
	echo "starting ${JAR_NAME}..."
	nohup /opt/jdk-11.0.24/bin/java $JVM -jar $JAR_NAME --spring.config.location=$APP_PATH/$APP_BOOTSTRAP_YML  > $APP_PATH/$APP_LOG 2>&1 &
    fi
}


#停止方法
stop(){
    is_exist
    if [ $? -eq "0" ]; then
        echo "killing ${JAR_NAME}..."
        kill -9 $pid
    else
        echo "${JAR_NAME} is not running"
    fi
}

#输出运行状态
status(){
    is_exist
    if [ $? -eq "0" ]; then
        echo "${JAR_NAME} is running. Pid is ${pid}"
    else
        echo "${JAR_NAME} is NOT running."
    fi
}
#重启
restart(){
    stop
    start
}

#备份
backup(){
        #根据需求自定义备份文件路径。
    BACKUP_PATH=/usr/local/webapps/backup/xxx-server/
        #获取当前时间作为备份文件名
    BACKUP_DATE=`date +"%Y%m%d(%H:%M:%S)"`
    echo 'backup file ->'$BACKUP_PATH$BACKUP_DATE'.jar'
        #备份当前jar包
    cp -r /usr/local/webapps/$JAR_NAME  $BACKUP_PATH$BACKUP_DATE'.jar'
}

#日志
log(){
    tail -n 100 -f $APP_PATH/$APP_LOG
}

#根据输入参数,选择执行对应方法,不输入则执行使用说明
case "$1" in
    "start")
        start
        ;;
    "stop")
        stop
        ;;
    "status")
        status
        ;;
    "restart")
        restart
        ;;
    "log")
        log
        ;;
    "exist")
        is_exist
        ;;
    "backup")
        backup
        ;;
    *)
usage
;;
esac
